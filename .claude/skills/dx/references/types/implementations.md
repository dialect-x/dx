# Trait declarations and implementations

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Declare a file-local trait with `(trait/private Read (read [Self] i32/T))`.
Within that file, use `Read` in private function bounds, method calls, implementations and the parent list of another private trait.
Its method signatures may use file-local types.
Each module owns its own declaration, so two modules can independently implement their private `Read` for i32.
Imported modules cannot name it.
Public function bounds, public trait parent lists and the prerequisites of an implementation for a public trait on a public type constructor must all be publicly visible.

Declare a prerequisite with `(trait Ordered :extends Equal (compare [Self Self] i32/T))`.
The parent can appear later in the module or come from an import.
Every receiver implementing Ordered must also implement Equal.
A generic function bounded by Ordered can call a function bounded by Equal or call an Equal method directly.
A whole-constructor implementation must guarantee the parent for every type argument its own bounds admit.
A bound on a method’s own type parameter applies only at calls to that method.
The compiler checks parents after collecting implementations, so an implementation of Equal can follow one of Ordered even if no code uses either trait.
If Equal is missing, the diagnostic points to Ordered in the `impl` declaration.
If the Equal implementation requires a stronger bound, the diagnostic names the unsatisfied bound and its type parameter first, then the parent requirement.

List multiple prerequisites after `:extends`, as in `(trait Key :extends Hashable Equal)`.
A receiver must implement every parent.
If two paths reach the same method declaration, `method` calls its implementation once.
If one parent redeclares a method inherited from another, the more specific declaration wins regardless of parent order.
If unrelated parents declare the same label, name the intended trait in the call, for example `(method Hashable code key)`.

In `(impl s/Score Counter (score current))`, the compiler checks `current` against the signature of `score` with `Self` bound to `Counter`.
The compiler checks the target even if no method call uses it.
A signature mismatch points at `current`.
A closed alias such as `(type/alias Row (array/T i32/T))` names one receiver.
An implementation for `Row` applies to integer arrays and leaves other element types available for separate implementations.
Parameter numbering starts at one for the receiver.
A whole-constructor implementation is checked with the constructor’s parameter names.
The same diagnostic points at a written `:default` function, including imported names.
The detail is `UnknownTarget`, `TypeParameterCount(expected, actual)`, `UnsatisfiedBound(trait_name)` for a default requiring a stronger bound, `ParameterCount(expected, actual)`, `ParameterType(index, expected, actual)` or `ReturnType(expected, actual)`.

A method declaration may end with `:default` and the name of a generic function.
For example, `(score [Self i32/T] i32/T :default default-score)` lets an implementation omit `score`.
The function takes a leading type parameter for the receiver.
Its parameter and result types must match the method for every receiver, and the declaring trait must imply any bounds on that parameter.
The compiler checks the default even if every implementation overrides it.
The target name resolves in the module declaring the trait, so it can name a private helper.

A default may call required methods on its receiver.
Calling an inherited method uses the override from the receiver’s implementation of the declaring trait, or specializes the default for that receiver when the implementation omits the method.
For example, `order/min` and `order/max` call default methods of `order/Ord`.
Each default calls `compare` once and returns the left operand on a tie.

An `impl` supplies each required method declared by that trait and may override its defaults.
An inherited method uses the parent’s implementation.
For example, if Equal declares `equal`, then `(method Ordered equal a b)` checks that `a` implements Ordered and invokes the Equal implementation.
If Ordered declares its own method with that label, naming Ordered selects its declaration and naming Equal selects the parent’s.
A derived trait may add zero methods.

An ordinary method takes a `Self` receiver first.
A static method selects `Self` by type.
A concrete implementation of a method with no type parameters uses a monomorphic function of the required signature.
A whole-constructor implementation maps its methods to generic functions.
There is one implementation per trait and concrete source type.
A type parameter can declare multiple bounds as `(T TraitA TraitB)`.
Bounds are checked when calling other generic functions too.
Concrete methods lower to direct Wasm calls.
The primitive `=` compares two i32 values.

To cover all applications of a generic type, give `impl` the bare constructor.
The target function’s leading type parameters correspond positionally to the constructor arguments.
Bounds on those parameters apply to the whole implementation.
Bounds on method parameters apply at the call.
See [pair.dx](../../../../../std/pair.dx) for structural equality and [trait.dx](../../../../../compiler/trait.dx) for resolution.
A concrete application of an already covered constructor cannot supply an overlapping implementation.
An overlap diagnostic shows both receiver types and points to both declarations.
When an explicit implementation in the entry namespace overlaps one in an import, the diagnostic points first to the entry declaration and uses its import aliases.
For a conflict with a derived implementation, the second location identifies the trait in the `:derive` list.

The same rule applies to built-in arrays.
For example, `(impl Display array/T (display display-array))` uses a generic method that takes `(array/T Item)`.
Nested arrays resolve their element bounds recursively.

Declare a trait under its local name in its defining module.
For example, `std/equal` declares `Eq` and uses `(method Eq equal x y)` internally.
Clients use `equal/Eq` in bounds, implementations and method calls.
Method labels stay local to the trait.

## Fixed receiver arguments

An implementation can fix some arguments of a generic type.
List the remaining parameters after `:params`.
Each parameter must appear directly or inside an [array](receiver-patterns.md), [struct or enum](receiver-patterns.md#struct-and-enum-patterns-in-trait-implementations), or [function type](receiver-patterns.md#function-patterns-in-trait-implementations).
Its first occurrence binds it in `:params` order.
Later occurrences require the same type.
Fixed arguments must be complete types.
The target function takes just the remaining parameters followed by any method parameters.
Their names can differ from the ones in the implementation.

```dx
(struct (Entry K V) [(key K) (value V)])
(trait Read (type Item) (read [Self] Item))

(fn (load A) [(row (Entry text/T A))] A (get row value))

(impl Read (Entry text/T V) :params [V]
  (type Item V)
  (read load))

(test "only the value type varies"
  (and (method Read read (new Entry "ready" true))
    (= (method Read read (new Entry "count" 42)) 42)))
```

Here `(Entry i32/T bool/T)` has no `Read` implementation.
A second rule for `(Entry i32/T V)` would be disjoint.
A rule for `(Entry K bool/T)` would overlap at `(Entry text/T bool/T)` and is rejected in either declaration order.
Bounds restrict when a rule can be used.
They never break ties between overlapping rules.

Ordinary and static methods use the same receiver matching.
Associated types, inherited methods and derived field bounds use the same remaining arguments.
See [executable examples](../../../../../tests/fixed-impl.test.dx) and [text-keyed JSON maps](../standard-library/decoding.md#json-objects-as-maps).

## Repeated receiver arguments

The pattern `(pair/T A A)` binds one type parameter.
Both elements must have the same type, so a method can safely return either one.

```dx
(import std/pair)

(trait Pick (type Item) (pick [Self bool/T] Item))

(fn (choose T) [(p (pair/T T T)) (left bool/T)] T
  (if left (get p first) (get p second)))

(impl Pick (pair/T A A) :params [A]
  (type Item A)
  (pick choose))

(test "the two elements have the same type"
  (= (method Pick pick (pair/make 20 22) false) 22))
```

A generic caller with `(pair/T X X)` can use this implementation.
Two independent parameters in `(pair/T X Y)` give no such guarantee.
The repeated pattern leaves room for a separate implementation on `(pair/T text/T i32/T)`.
It overlaps with `(pair/T text/T V)` because both match `(pair/T text/T text/T)`.

Parameter names belong to their own implementation.
Overlap checks combine the equality constraints on positions from both declarations.
See [receiver tests](../../../../../tests/repeated-impl.test.dx) and [shared folds](../standard-library/folds.md).

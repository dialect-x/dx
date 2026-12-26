# Reading inferred permissions

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Type queries can infer a host row for a closure or native reference wrapped in consecutive standard options.
The helper and its callback can return [supported built-in values](shared-rows.md#values-in-callback-rows).
Both can also take and return nested enums, records and typed arrays.
For example, `(struct (Event A) [(value (option/T A))])` qualifies at `(Event i32/T)`.
The checker follows every type argument, field and case payload to a supported built-in value.
Mutable fields follow the same type check.
An opaque representation outside its defining namespace prevents this inference.
The checker examines up to 128 distinct record, enum or declared array types per input, result, error type or generic argument.
Repeated uses of the same specialization count once.
For example, callbacks of type `(-> tcp/Error i32/T unit/T)` and `(-> (result/T i32/T bool/T) unit/T)` can share a row with their respective helpers.
A recursive link to the same specialization adds no new fields.
For example, `(list/T i32/T)` qualifies because the tail returns to the same list type and the head carries an integer.
A single closure-bearing case prevents this inference even if the caller uses another case.
The checker also declines the proof if recursion keeps wrapping a type argument in a new constructor.
The option can be required, marked `:optional` or defaulted to `(variant _ None)`.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)
(fn invoke [(n i32/T) (f (option/T (-> i32/T)) :optional)] i32/T
  (match f ((Some callback) (+ n (callback))) ((None) n)))
(fn local [] i32/T 2)
(fn pure [] i32/T :effects [] (+ (invoke 20) (invoke 20 :f local)))
(fn host [] i32/T :effects [read] (invoke 1 :f read))
```

Querying `invoke` shows `(-> i32/T (option/T (-> i32/T :effects [(row 1)])) i32/T :effects [(row 1)])`.
The row marks the inner callback and retains the position of the outer parameter.
For a native reference, use `(option/T (FnRef i32/T))` as the parameter type, invoke it with `(apply callback)` and pass `:f (ref/func local)`.
The query then marks the payload as `(FnRef i32/T :effects [(row 1)])`.
For a generic helper, query its name at a call site where the callback inputs, callback result and helper result resolve to supported data types.
For example, an optional `(option/T (-> A A))` can show a row at both `i32/T` and `bool/T` calls while the declaration stays unannotated.
An `(option/T A)` parameter cannot acquire a callback row just because a caller passes a function.

The omitted argument contributes no host calls.
Supplying `local` also keeps the call pure while supplying `read` requires permission for that import.

An optional transform can also return the same record type it receives.

```dx
(import std/option)
(struct Point [(x i32/T)])
(fn (change A) [(value A) (f (option/T (-> A A)) :optional)] A
  (match f ((Some g) (g value)) ((None) value)))
(fn shift [(p Point)] Point (new Point (+ (get p x) 1)))
(fn run [] i32/T :effects []
  (get (change (new Point 41) :f shift) x))
```

Here `run` returns `42`.
Omitting `:f shift` returns the original point and gives `41`.
Querying `change` at this call shows the same `(row 1)` on the callback and the helper.
If a record contains a function, the checker must still account for invoking that function separately.

Required native references and closures can contribute separate rows in the same signature.
A call through an unresolved callback or a mutable field can leave the arrow unannotated.
An unannotated arrow gives no guarantee of host independence.
When a helper ignores an unrestricted callback, `dx type` can show `:effects []` on the helper while leaving the callback arrow unannotated.
If the helper only calls a host import such as `read`, its own row shows `:effects [read]`.
Each call through a local alias of an imported helper specializes the row independently.

For a factory, read the outer arrow for creation and the inner arrow for invocation.
For example, `(-> (-> i32/T :effects [read]) :effects [open])` allows the factory to call `open` and the returned closure to call `read`.
Discarding the closure skips its invocation.
This also applies to an unused local binding or an earlier value in `do`.
In `(let f (do (open) (lambda [] (read))) 0)`, the function needs permission for `open` alone.
Replacing `0` with `(f)` also requires permission for `read`.
An empty outer row says nothing about the effects of a returned callback whose own arrow is unannotated.

For a generic helper that invokes a callback and calls a static trait method, query the helper name at the call site.
With supported built-in type arguments, `dx type` can include imports from the selected trait implementation.
For example, one specialization can show `:effects [(row 0)]` while another shows `:effects [read (row 0)]`.
The declaration can still show a plain arrow when it needs a type argument to resolve the method.

Each `(call f)` must name a distinct parameter whose type is a function such as `(-> A B)` or `(FnRef A B)`, optionally wrapped in consecutive `option/T` layers.
Aliases work as well.
An unconstrained type variable alone cannot establish that the payload is callable.
A local binding that shadows `f` receives no permission from the parameter.
When a bounded caller forwards its own callback it can declare the corresponding parameter in its own bound.
These annotations describe a named function’s body and leave the function type and Wasm signature unchanged.

## Static method effects

A type argument can select a host operation even when a function takes no callback.
In a named function’s `:effects` list, grant the call to the exact [method reference](../types/methods.md) on that type parameter.

```dx
(import std/default :as d)

(fn (fresh (A d/T)) [] A
  :effects [(call (method/ref d/T value A))]
  ((d/value A)))

(fn offline [] i32/T :effects [] ((fresh i32/T)))

(test "a method effect follows the selected default"
  (and (= (offline) 0) (text/= ((fresh text/T)) "")))
```

The bound on `fresh` allows the effects of the selected default even through `d/value`.
The integer default requires no host imports.
A default implementation that calls `read` would require its caller to allow `read`.
Calling `read` directly inside `fresh` would require a separate permission on `fresh`.

If the static method has its own type parameters, supply [explicit type arguments](../types/methods.md#explicit-method-type-arguments) in the grant.
For example, `(call (method/ref Order (prepare i32/T text/T) A))` permits the integer quantity and text error in the [order example](../../../../../docs/guide/method-effects.md).
The same grant cannot cover a call with a boolean value.
Each type argument must be known data and satisfy the method's bounds.
The call itself can infer the same types.
The receiver must be a bounded type parameter.
Another binder with the same trait has a separate dependency.
This grant applies only to the named function’s own calls.
It cannot grant effects to a returned closure or relax a callback argument’s contract.
If the method reads configuration and returns a function that prints, fetching the function already needs the read.
Invoking it also needs permission to print.

At the declaration, `dx type` shows `(-> A :effects [(call (method/ref d/T value A))])`.
At the use inside `offline` it shows `(-> i32/T :effects [])`.
The [effect report](../commands/grants.md#querying-host-access) follows each concrete implementation independently.

### Static methods with data arguments

The method can take [data arguments](shared-rows.md#values-in-callback-rows).
The grant covers the selected implementation.
The caller still needs permission for host operations it performs to compute the arguments.

For example, `json/read-as` parses a document and passes a JSON tree to the chosen decoder.
The port reader uses a derived decoder with no host calls.

```dx
(import std/json)
(import std/result)

(struct Setting [(port i32/T)] :derive [json/Decode])

(fn (parse (A json/Decode)) [(s text/T)] (result/T A json/ReadError)
  :effects [(call (method/ref json/Decode decode A))]
  (json/read-as s))

(fn settings [(s text/T)] (result/T Setting json/ReadError)
  :effects []
  (parse s))

(test "a method effect checks the decoder selected by the result type"
  (and
    (match (settings "{\"port\":8080}") ((Ok {port 8080}) true) (_ false))
    (result/is-err (settings "{\"port\":false}"))))
```

A callback, an unresolved `Self` or an open associated type in an input prevents this grant.
The checker also examines fields and case payloads for hidden callbacks.

A method can return a closure over its data arguments.
The [offset example](../../../../../tests/static-methods.test.dx) calls a method reference twice with different arguments and runs each returned closure.
Its caller can declare `:effects []` because the selected implementation and both closures use only integer arithmetic.

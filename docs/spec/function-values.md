# Functions, closures and propagation

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The backend emits `raise`, `try/result` and `try/option`.
It evaluates the operand once and reuses a matching failure object when no conversion is needed.
A changed success type requires a fresh failure of the destination type.
An inline error mapper has its own return boundary and can capture locals.
Named mapper functions are direct calls.
Other mapper values use an indirect call on the failure path.

The dX backend supports `FnRef` signatures with zero, one or multiple Wasm results.
A known native signature or the arguments and result of an immediate `apply` can specialize a generic declaration.
Each native entry uses the concrete parameter types to normalize boolean and unit inputs from the host.
The name resolves to a function declaration even when a local binding has the same spelling.
A native reference needs only the code signature and takes no environment argument.
The backend can compile the integer option in [std/argument.dx](../../std/argument.dx) with its native conversion callback.

A [native reference](../../tests/native-results.test.dx) made with `ref/values` exposes a zero-result entry for unit or a multi-result entry for a right-nested pair.
The same function can supply a single pair reference through `ref/func`.
[Receiver matching](../../tests/native-impl.test.dx) distinguishes these shapes even behind aliases or in arrays.
The checker infers type parameters from individual result slots and verifies the result count again after specialization.
Local and imported function tables support `table/get`, `table/set`, `table/size`, `table/call` and `table/call-values`.
A typed table checks the written call signature at compile time even when the entry is nullable.
For `funcref` and `non-null-funcref`, the written signature determines the Wasm dispatch type.
Null, out-of-bounds and mismatched entries trap at dispatch.
An erased call with result `unit/T` expects zero Wasm results unless the explicit signature declares a single unit slot.
In an active or passive element segment, a bare `import/fn` name with result `unit/T` keeps that zero-result signature in an erased table or an explicitly zero-result slot.
A typed slot such as `(FnRef i32/T unit/T)` requests the dX adapter that returns a unit value.
Use `ref/values` for a dX procedure or a function that returns multiple native results.
The slot expression runs before the arguments and the indirect call reads the entry after they run.
Local tables support nullable reference slots, constant reference initializers and active element segments.
`table/fill`, `table/grow` and `table/copy` use the corresponding Wasm instructions.
Copies can widen reference types and preserve the identity of stored values.
Active segments target local or imported tables using the same table index space.
The compiler retains their target even when no reachable code reads it because initialization can trap.
An active segment can target another namespace’s table while resolving private callbacks and global offsets in its own namespace.
The standalone compiler validates passive segments in their defining namespace and emits reachable segments before declarative and active segments.
An unannotated segment of named functions has element type `non-null-funcref`.
A null entry or global read changes the default to `funcref`.
An explicit annotation can preserve a typed callback signature across table and array initialization.

A `variant/fn` constructor lowers to a lambda with one parameter per payload field.
A callback signature can supply generic arguments or the enum owner for `_`.
An [immediately applied constructor](../../tests/variant-functions.test.dx) uses ordinary variant construction with positional arguments.
An empty case can supply the enum owner while a sibling case supplies a payload type.
A local binding of a generic case reference can specialize independently at calls and callback arguments.
Partial owner annotations fix the written types and open fresh slots for the holes.
Aliases share the same closure at a given signature while separate bindings remain distinct.

Lambdas and ordinary named function values share a closure representation.
A recursion group pairs the code signature with an open struct containing the function reference.
Captured values occupy immutable fields of a subtype and nested lambdas forward outer bindings by binder identity.
The code receives the closure before its explicit arguments.
Calls evaluate the callee once and use `call_ref` or `return_call_ref` unless the compiler can [call the code directly](elimination.md).
Direct calls still pass the current closure, including when a nested lambda captures a parameter.
Boolean and unit positions carry type markers so signatures with identical Wasm storage remain distinct.

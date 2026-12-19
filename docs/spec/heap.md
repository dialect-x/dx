# Heap layout and runtime identity

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

[Runtime type checks](../../tests/reference-cast.test.dx) can distinguish named records from other namespaces even when they have identical fields.
Use `eq/of-ref` to widen a GC reference without changing identity or nullability.
Use `ref/test` to check the target type and `ref/cast` to narrow the value or trap.
Place `:wasm/exact` before a concrete record, array or native `FnRef` target to reject proper subtypes.
A nullable exact target also accepts null.
A successful exact cast returns `(:wasm/exact T)` for a [record or array](../../.claude/skills/dx/references/wasm-interop/references.md) or [native function](../../.claude/skills/dx/references/wasm-interop/references.md#exact-function-references) of type `T` and retains any enclosing `Nullable`.
An exact type can occur in parameters, results, local bindings, casts and checked patterns.
It widens to its ordinary type.
An explicit `as` or binding annotation can give a fresh record or array its exact type when the declared heap matches the allocation.
A function result annotation alone leaves a constructor ordinary.
A stored value of the ordinary type requires a dynamic check before it can fill an exact slot.
Executing an exact check requires Wasm custom descriptors.
Nominal casts require runtime identity for the concrete target, including the components of array and function types.
The entry namespace’s own unmarked nominal records and enums cannot serve as cast targets.
A record or declared array with `:wasm/structural` can serve directly as a target, including under `Nullable`.
Its layout alone cannot identify a containing array or function type for a checked cast.
[Checked patterns](../../tests/checked-patterns.test.dx) test the type before projecting a payload or field.
A concrete record pattern covers only that type, while `(struct _)` covers the entire struct class.
The other equality reference classes are `array` and `i31`.
[Closures](../../tests/closure-casts.test.dx) retain their captures when narrowed from `eq/T`.
Native function references use `funcref` and can be narrowed to a concrete `FnRef` signature.

Packed byte arrays support literals, repetition, length, signed and unsigned reads, writes, fill and overlapping copies.
The dX compiler checks [byte-array patterns](../../tests/byte-array.test.dx) over the unsigned range from 0 through 255.
It checks the length before reading any elements, skips wildcard loads and binds each captured byte as an ordinary `i32/T`.
A failed guard can mutate the contents of an ordinary or packed array through an alias.
The checker preserves length-only exclusions and conservatively discards earlier element constraints that the guard might invalidate.
For an earlier [array or enum alternative](../../tests/array-patterns.test.dx), the checker considers each top-level `:or` choice separately.
A guard that replaces an array element can make the same element pattern reachable again while leaving previously matched enum tags excluded.
This can lose precision for nested patterns or overlapping prefixes.

The reader’s `maybe-i32` returns a standard option that a bootstrap consumer can inspect directly.
The subset includes integer operations, local bindings, conditionals, short-circuit logic, sequencing, traps, labeled arguments, defaults and tail calls.
A `while` loop requires a boolean condition and a unit body.
Its optional label is visible in the body and can shadow an outer loop label.
A transfer in the condition still targets an enclosing loop.
A `return` exits the nearest function or lambda.
A `leave` targets the nearest matching `block` in the same function or lambda.
Its value and the ordinary fallthrough must agree with the block result type.
[Propagated errors](../../tests/propagation.test.dx) from `raise` and `try/option :error` share type information independently of successful returns.
A typed `:map-error` callback can supply a missing error type for an `Ok` operand.
The dX backend supports local and imported exception tags with ordered payloads, multiple `catch` or `catch/ref` arms and an optional final `catch/all`.
A captured exception retains its tag and payload across storage and `rethrow`.
A null exception reference traps on rethrow.
An imported exception tag keeps its identity when re-exported, thrown or caught.
Calls inside the protected expression retain their exception handler even in an explicit return.
Wasm traps bypass the handler.
The backend also supports `i64/from-bits` with high and low words in that order.

Named functions and lambdas can destructure nested pairs and records in their parameter lists.
Each pattern takes one Wasm parameter and projects its fields at function entry.
Names must be unique across the parameter list except for `_`.
The surrounding call can supply a destructured lambda input type through a later argument.
A closure that captures a projected field keeps the value from function entry even if the field is reassigned.

Pair and record patterns in `let` and `let/*` evaluate their initializer once.
Pair patterns also work in `match`, including inside enum payloads.
Nested bindings may discard values with `_` and use record field shorthand.
Square brackets require the standard pair type, including through a namespace alias.

## Identity and field layout

The [identity encoder](../../compiler/identity.dx) encodes the defining namespace, declaration name and type arguments of imported records and enums.
The writer includes those bytes in sibling function signatures in the same WasmGC group.
This distinguishes values with identical field layouts without adding fields to each instance.
The entry module’s own declarations remain unmarked.
When a type argument contains a native callback, the identity includes its complete result vector.
An empty vector `[]` differs from a single `extern/T` result, even for a phantom argument with no corresponding field.
Rebuild both sides of existing module boundaries that use callback result vectors as type arguments.

Enums use a WasmGC recursion group with an open tag struct.
When any case has a payload, each case gets its own final subtype in declaration order.
The group and case positions determine whether separately compiled modules can exchange these values.
Patterns check the tag before casting to the subtype and reading the payload.
The [reader tests](../../tests/signatures.mjs) check message text and source locations on malformed inputs.

Records use WasmGC structs with fields in declaration order.
The backend resolves generic field types before interning layouts and preserves field mutability.
[Packed fields](../../tests/fields.test.dx) use 8-bit or 16-bit WasmGC storage and unsigned loads.
Construction and assignment truncate automatically.
Pattern coverage uses the unsigned storage range while a bound field value has the ordinary `i32/T` type.
Packed fields need a custom JSON decoder to check the input range.
Named construction evaluates inputs in written order.
Field reads and writes preserve identity through aliases.
A `with` copy reads inherited fields before evaluating replacements and allocates a fresh record.
Record patterns bind projected values before guards run.
The comparison suite reads both fields of the [reader’s](../../std/reader.dx) private `Position` result from an independent Wasm module.

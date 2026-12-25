# Native calls and stored signatures

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

The [signature checker](../../compiler/signature.dx) stores a nullable reference to the declaring definition of a named callback or continuation.
Aliases preserve that identity.
Two anonymous callbacks compare their parameter and result slots structurally.
The [signature tests](../../compiler/signature.test.dx) distinguish two named declarations with the same slots and check both directions of a named and anonymous comparison.

[Closure casts](../../.claude/skills/dx/references/types/casts.md) recover a callable value from `eq/T` with `ref/test`, `ref/cast` and `:is`.
The original environment survives narrowing.
A general struct pattern covers all closures.
Direct host imports keep their existing type restrictions.

[Checked callback casts](../../.claude/skills/dx/references/types/casts.md) accept native functions that take or return dX closures.
`ref/test`, `ref/cast` and `:is` require stable runtime identity throughout the signature.
This also permits arrays of such closures across module boundaries.
A local record without a package identity disqualifies a signature even inside a nested closure.

A [generic native reference](../../.claude/skills/dx/references/wasm-interop/callbacks.md) can specialize from the expected `FnRef` type, including through `cont/new` with a fully or partially known `cont/T` result.
For `ref/values`, the compiler matches zero slots to `unit/T` and multiple slots to a right-nested pair.
A [partially known result list](../../.claude/skills/dx/references/types/callback-choice.md#partially-known-callback-results) can specialize a zero-argument callback from a single slot.
Immediate `apply` and `cont/resume` of a fresh `cont/new` can infer the specialization from positional arguments or the expected result.
Trailing `:on` clauses are checked against the specialized continuation.
When `cont/bind` consumes a fresh `cont/new`, its supplied arguments and the expected continuation signature jointly specialize the callback.
Typed global, table and element initializers share the same entry as expressions.
An erased `funcref` alone supplies no type arguments.

For an unspecialized generic function reference, the standalone checker names the first missing type argument and the referenced function.
When `apply` invokes a native reference or a variant constructor, value argument errors identify `apply`.
When it invokes a named dX function directly, they identify the function.

The standalone compiler binds native results from named `import/values` calls and `table/call-values` directly when a pattern names or ignores every slot.
The same pattern can call a nongeneric dX function through its native entry, including a private helper with no exported label.
A right-nested pattern such as `[first [_ last]]` avoids allocating intermediate pairs.
Keeping a pair as a value still uses the ordinary pair representation.
The host function runs once even if every result is ignored.
Each boolean result is normalized before binding.
For a table call the index expression runs before the arguments and the table lookup happens after them.
Recovery preserves Wasm operand order by capturing arguments before evaluating the index.
It can recover nullable array references in indirect call signatures when their types keep the same identity across modules.
[Recovery tests](../../tests/wasm/values-recovery/run.sh) compare direct and indirect calls, tail calls and re-exports against original Wasm modules.
[Callback tests](../../verify/callback-adapter.dx) check boolean normalization, non-null function references and evaluation order.
[Command tests](../../tests/wasm/result-inference/results.wast) check that a host failure propagates even when every result is ignored.

## Stored callback signatures

[Callback fields and array elements](../../tests/wasm/callback-field-recovery/check.dx) now retain records referenced only through a stored function signature.
The tests call selected and complete providers from an independent client, check 128 successive record boundaries and reject imports that require unavailable package identity.

[Typed function globals](../../tests/wasm/callback-subtype-recovery/record-global.sh) preserve record arguments across module boundaries.
The tests link original and rebuilt clients against selected and complete providers, replace a named or null callback and reject incompatible record layouts.

[Continuation globals](../../tests/wasm/continuation-link-recovery/run.sh) retain record parameters across imports, exports and typed null initializers.
The linking tests pair each original and rebuilt provider with both clients.
The standalone reader also preserves an array result when a continuation moves from a mutable global into a table before resumption.

[Recursive record callbacks](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can receive and return a typed continuation.
The [continuation tests](../../tests/wasm/continuation-recovery/run.sh) resume values through required and nullable signatures across two rebuilds.
A separate test passes a record to the resumed function and checks that selecting only the enclosing record keeps the parameter type visible.

[Recursive record callbacks](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can receive and return earlier standalone typed function references.
The [linking tests](../../tests/wasm/callback-entry-recovery/nested.sh) preserve function identity and reject differences in inner parameter width or nullability.
The callback field counts as level one and shares its 4,096 expansion units across nested signatures.

[Recursive record callbacks](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can reference earlier records and arrays including members of recursive aggregate groups.
The [linking tests](../../tests/gc-recovery.mjs) check equivalent groups at different indices, dependencies visible only through callback signatures and a layout mismatch in an earlier record.

[Recursive callback recovery](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) now finds the record in any parameter or result, including the sole result of a zero-argument factory.
The [cross-module tests](../../tests/gc-recovery.mjs) exercise selected exports and repeated rebuilds while rejecting lookalike signatures outside the group.

[Recursive record callbacks](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) now accept external references, other supported abstract references and additional arguments of the record type.
The reader preserves zero and multiple results and distinguishes groups by every slot.
The [linking tests](../../tests/gc-recovery.mjs) exchange host objects and records between original and rebuilt modules.

[Wasm recovery](../../.claude/skills/dx/references/wasm-reader.md) accepts reference parameters on conditionals, blocks and loops.
Each arm starts with the declared input types even when the stack holds narrower operands.
The [runtime checks](../../tests/wasm-sections.mjs) compare host call order, reference identity, loop backedges and implicit else results.

## Native function results

Use `export/values` to expose a unit result as zero Wasm results or a right-nested pair as multiple results.
Native export labels and `ref/values` share a function while ordinary dX calls preserve their original result.
The standalone compiler emits native function bodies for zero or multiple results.
Compatible direct calls, calls through references and table calls can forward those results in tail position.
An imported function returning a single pair still needs a conversion when the caller exposes its fields as native results.
Use `import/values` for a host function with at least two results.
Ordinary dX calls receive a right-nested pair and re-exports preserve the native result order.

## Zero and multiple results

The final `[]` in `(FnRef i32/T [])` or `(cont/T [])` denotes zero native results.
Use `ref/values` to select that entry for a dX procedure.
Applying or resuming it produces a dX unit value.
For multiple results, write the slots in order, as in `(FnRef i32/T [i32/T i64/T])`.
A matching `ref/values` entry returns both fields of a pair on the Wasm stack.
Applying it or resuming its continuation produces a right-nested pair in dX.
When a positional pattern immediately consumes every native result of `apply`, the self-hosted compiler binds or drops each stack value without constructing a temporary pair.
Keeping a pair suffix as one value still uses the ordinary pair representation.
The [recovery check](../../tests/wasm/cli-callback-recovery/vectors.sh) rebuilds a callback returning an integer, a nullable array and a wide integer twice.

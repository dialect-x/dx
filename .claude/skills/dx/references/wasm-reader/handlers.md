# Exception handlers and dynamic tests

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

The body reader decodes `try_table` with its block type, ordered catch clauses and nested instructions.
Tag indices and label depths are separate immediates.
Declaration recovery emits a dX `try` with tagged catches and an optional final `catch/all`.
Repeated tagged catches retain their original order.
Clauses after the first `catch_all` or `catch_all_ref` still undergo label, tag and payload checks but generate no handlers.
A selected export needs no imports used only in those omitted clauses.
The depth in each catch counts labels enclosing the try table, starting at zero.
Branch instructions inside the protected body also see the try table’s own label.
Catches check the payload against the destination label.
Scalar i32 and i64 payloads are supported within the existing block and function layouts.
A reachable `catch_all_ref` emits a `catch/all` with an exception binding and transfers that reference to the enclosing label.
A Wasm `throw_ref` emits `rethrow`.
A tagged `catch_ref` emits `catch/ref`, binding the payload first and the original exception last.
A two-result block can receive different types, for example an i64 payload followed by a nullable exception reference.

The body reader also decodes a legacy exception block as `(LegacyTry type body handlers)`.
Each `wasm/LegacyCatch` holds an optional tag index and its instructions.
A missing tag marks the final `catch_all`.
Repeated tagged handlers retain source order.
A handler starts with only its tag payload while the protected body starts with the block parameters.
The body and handlers share the original result label at depth zero.
An exception thrown by a handler skips the other handlers of that same try.
A try without handlers behaves like a block.

Recovery emits the ordinary dX `try` and `catch` forms, which compile to modern `try_table` instructions.
A misplaced catch or a handler following a catch-all reports `InvalidCatchClause` at the delimiter.
Recovery checks tag indices and rejects result-bearing tags even in skipped legacy catches.
Selecting an export still drops imports used only in a skipped handler.
Legacy `rethrow` and `delegate` remain unsupported.

For `return_call`, `return_call_indirect` and `return_call_ref` under a handler, a labeled block carries the evaluated arguments and any dynamic target out of the protected expression.
The call runs outside all handlers in the current function.
An ordinary call followed by `return` still runs inside the handler.

A reachable Wasm `throw` recovers as `(throw tagN operands...)`.
Declaration recovery includes the exception tag even when its only use is a throw.
Integer payloads retain their widths, and calls producing payload values execute once in source order.
A trapping operand skips later operands.
The instruction reader also reports a truncated tag index within a function body.

## Exact references in recovered declarations

An [exact function import](../wasm-interop/imports.md) retains `:wasm/exact` after any `:wasm/type` annotation.
The named type preserves open declarations, parents and supported recursion groups.
An immutable non-null [function global](../wasm-interop/globals.md) with an exact heap type also retains `:wasm/exact` on its import or definition.
Its initializer must supply the same exact type, including the position within a recursion group.
The reader rejects a proper subtype even when the parameters and results match.
Immutable [record and array globals](../wasm-interop/globals.md) carry `(:wasm/exact T)` in the value type, optionally wrapped in `Nullable`.
Their initializers can allocate the matching heap, supply a compatible null or copy an earlier immutable global.
An exact read retains the declared heap and nullability.
Mutable exact globals and nullable exact function globals remain unsupported.

For a supported indexed target, the reader preserves an exact dynamic test or cast with `:wasm/exact` before the target type.
The same check reconstructs the matching path of `br_on_cast` and `br_on_cast_fail`.
A known proper subtype still needs the runtime test against its exact parent.
Successful exact casts, parameters, results and locals keep `(:wasm/exact T)` for [records and arrays](../wasm-interop/references.md) and [native functions](../wasm-interop/references.md#exact-function-references).
The reader resolves duplicate layouts to the same canonical slot and preserves nullability and recursion group position.
The reader also preserves exact slots inside supported callback signatures and native result vectors.
An exact child reference can widen to its ordinary parent but cannot stand in for an exact parent.
The reader annotates a direct `struct.new`, `struct.new_default` or array construction with `as` when the function result, current control result or immediately assigned local calls for the same exact heap.
A later argument, another field initializer or a computed fill count can separate the allocation from its use.
If a reachable call argument or aggregate initializer requires the exact type, the reader renders the decoded body again with that constructor annotated.
The same rule applies to field, array and table writes.
Direct, indirect and reference calls use the parameter type at the call site, including in tail position.
The reader checks the call site signature even when the callee is known to accept a wider parameter.
Constant initializers keep the annotated constructor inline.
The allocation supplies the exact type without an extra cast.
Storing it in an ordinary local discards that information.
Function constants and native function global reads expose the ordinary dX callback type.
Recovery rejects an exact result supplied by an ordinary reference, including a bare `ref.func` or a read of an ordinary global.
Exact continuation references in signatures, exact function tables and segments and casts that lack a representable runtime identity remain unsupported.

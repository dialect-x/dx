# Function tables

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

When widening recovery, check both the source compiler and the recovered call.
Reuse `signature-layout` for direct and indirect calls.
Exercise the original and rebuilt consumers against the same independently assembled provider, including a runtime mismatch.
Reject a recursion group if the recovered call would lose its type identity.

Match `(TableSize index)` in a body to read the unsigned table index.
The byte span limits both the prefixed opcode and the index.
Declaration recovery resolves indices in the combined space of imported and local tables.
It emits `import/table` with the original host labels or `table` for a local, preserving limits, signature and nullability.
A 64-bit table has `i64/T` before its element type.
Large bounds use the same exact `i64/literal` bit patterns as memory64.
The slot index in a read, write or indirect call matches the address type of the selected table.
Slot types include `funcref`, `non-null-funcref`, `FnRef` and nullable `FnRef`.
A local non-nullable table needs an initializer.
The reader accepts `ref.func`, matching `ref.null` and `global.get` of an immutable imported function reference.
Selecting just the table includes the required global.
Active element segments then overwrite their slots in module order.
Repeated reads share a declaration.
A read before a host call observes the size before the call.
Unknown indices, unsupported initializer expressions and unsupported table types report `UnsupportedTable index`.
Expression-only recovery also reports this error because it has no table declarations.

Match `(CallIndirect opcode-offset type-index table-index)` or `(ReturnCallIndirect opcode-offset type-index table-index)` for table calls.
Recovery accepts a final, parentless singleton function type or a [named callback](../types/native.md).
A recovered `table/call` or `table/call-values` carries `:wasm/type` for a named callback so its group identity survives even when the table stores erased references.
The [mixed table test](../../../../../tests/wasm/cli-callback-recovery/imports.sh) invokes both a grouped callback and an ordinary function of the same signature and checks that dispatching with the wrong type traps.
The [cross-module tests](../../../../../tests/wasm/cli-callback-recovery/results.sh) cover imported entries, ordinary dispatch and tail calls with zero or multiple results.
Its parameters and results can mix i32, i64, f32, f64, supported abstract GC references, exception references and typed callbacks.
Parameters and results can also reference arrays whose element types preserve identity across modules.
An array alias used only inside the call stays private.
A direct record or declared array parameter or result can use a [checked immutable layout](aggregates.md).
Records and arrays that depend on nominal record identity cannot cross this boundary.
Use the [callback signature rules](callbacks.md) for parameter and result types.
Nullability is preserved.
Recovery captures Wasm arguments before the slot index to preserve operand evaluation order.
Zero or one result uses `table/call`.
Multiple results use `table/call-values` and right-nested pairs in Wasm order, with the last result on top of the operand stack.
A native tail call forwards the values directly.
The Wasm instruction checks bounds, nullability and the runtime signature.
For a local target with zero or multiple results, recovery writes `(ref/values name)` in element segments and table updates.
Repeated references have the same identity.
If the recovered function is also exported, its `export/values` entry shares that identity.

For a standalone open or derived callback, recovery writes the active segment’s declared type between the offset and the entries.
A child segment can initialize a parent table without changing the parent type seen by readers.
The [callback table tests](../../../../../tests/wasm/callback-subtype-recovery/table.sh) check shared updates, null entries and runtime dispatch after two recovery passes.

A mismatched `call_indirect` signature on a typed table is valid Wasm.
When the requested signature and the element type are related by inheritance, the reader preserves the requested type so the runtime can check the chosen entry.
For an unrelated anonymous target, the reader writes an explicit `:wasm/type (FnRef ...)` when both sides have stable runtime identities.
This keeps the actual Wasm bounds, null and signature checks even if the displayed parameters and results agree.
For unrelated named targets or layouts that lack the required identity, the reader preserves operand evaluation, reads the indexed slot for the bounds check and emits a trap.
This fallback can report an unreachable instruction for a null or mismatched slot.
A mismatched `table.copy` is invalid before execution.
See [typed table tests](../../../../../tests/wasm/table-recovery/typed.sh) for mismatched imports and observable argument evaluation.
Run `tests/run-wasm.sh gc-recovery`.

Match `(TableGet index)` and `(TableSet index)` for slot access.
A recovered read carries the declared slot type into later instructions such as `call_ref`.
Check stores, growth, fills, copies and segment initialization against that same type.
A transfer can widen a non-null entry into a nullable destination, erase a signature or copy a record into an ancestor slot.
The same ancestry check applies to array copies and initialization from element segments.
For active segments, recovery checks each entry against the segment type before widening it to the table type.
The reader preserves [exact record and array elements](../wasm-interop/reference-tables.md#exact-table-elements) on local and imported tables, active and passive segments and typed nulls.
An imported mutable table still requires its declared element type, including exactness and nullability.
Reject narrowing and signature mismatches even when the transfer count is zero.
For example, a function can read a slot, clear it, then write the saved callback into another slot.
Both reads and writes preserve the Wasm bounds trap and its order relative to other writes.

Match `(TableCopy destination source)` to read both unsigned table indices.
The reconstructed `table/copy` takes the destination offset, source offset and count in that order.
Native Wasm copy semantics preserve reference identity and handle overlap even when two imports bind the same host table.
Each offset uses its table’s address type and the count uses the narrower width.
Table recovery emits active segments in their original order, including segments on tables used only during initialization.
Entries may be compact function indices or single `ref.func` expressions.
A nullable `funcref` segment can also use `ref.null func` to initialize or clear a slot.
Unsupported active initializers report `UnsupportedTable`.

Match `(TableInit segment table)` and `(ElemDrop segment)` when reading instructions.
The recovered dX call uses `(table/init table segment destination source count)`.
The destination follows the table width, while the segment offset and count are always i32.
Each referenced passive segment is declared once, and its entries can mix functions and nulls.
Dropping the segment leaves copied slots intact.
Active and declarative segments are empty when a function accesses them after instantiation.
Unknown segment indices and unsupported segment types report `UnsupportedElement index`.
Whole-module recovery retains passive segments with descriptor allocations even if no function accesses them.
A declarative segment with one of these allocations reports `UnsupportedElement` because an empty segment would lose a potential trap at instantiation.

Match `(TableGrow index)` or `(TableFill index)` for table mutation.
Declaration recovery emits `table/grow` or `table/fill` for the same supported tables as `table.size`.
The initializer can be a null in the function heap hierarchy, a declared function with a recoverable signature or a supported typed callback.
The table stores the supplied reference, preserving callback identity.
Growth returns the old size or −1 on failure, with the same width as `table.size`.
Filling zero entries at the end succeeds.
A fill extending past the end traps before writing any slots.

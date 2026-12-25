# Recovering typed callbacks

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

The [Wasm reader](../../std/wasm.dx) uses `ref/values` for imported functions with zero or multiple Wasm results.
[Callback tests](../../tests/wasm/callback-entry-recovery/run.sh) check native signatures and identity after erasure and storage in a typed table.

[Wasm recovery](../../std/wasm.dx) recognizes corresponding callback and record types across copies of a recursion group.
The callback and its position contribute to group identity even when no field references it.
Repeated references inside a group share one resolved callback signature.
The [linker](../../tests/wasm/cli-callback-recovery/siblings.sh) and [runtime tests](../../tests/gc-recovery.mjs) check mismatched groups at import and indirect call boundaries.

[Wasm recovery](../../std/wasm.dx) retains open and derived function types within ordered recursion groups.
An internal parent keeps its slot and an external parent keeps its identity even when a sibling has an identical signature.
The [callback tests](../../tests/wasm/callback-group-recovery/subtype.sh) link rebuilt children through both declarations, check wider parameters and narrower results and keep null calls trapping at runtime.

[Named native callbacks](../../.claude/skills/dx/references/types/native.md) can take or return themselves and other callbacks in the same cycle.
The checker follows one layer of a declared signature at a time and still rejects cycles of plain aliases.
[Generic record checks](../../verify/phantom-tag.dx) distinguish imported callback declarations even when the argument occupies no storage.
[Continuation tests](../../tests/commands/proposals.sh) bind a prefix of a named callback and return the shorter continuation across a function boundary.

[Callback recovery](../../.claude/skills/dx/references/wasm-reader/groups.md) now names recursive function signatures and retains each sibling's position in the recursion group.
Run `tests/run-wasm.sh cli-indirect-recovery` to check [indirect dispatch](../../tests/wasm/cli-indirect-recovery/check.dx) before and after recovering either export or both.
The fixture checks the export order, ordinary and tail calls and the distinct traps for a wrong signature and a missing table slot.
A [recursive singleton](../../tests/wasm-recovery.test.dx) stays distinct from a separate callback with the same visible slots.
The [linking tests](../../tests/wasm/callback-entry-recovery/cycle.sh) cover recursive result references through a table and the [record checks](../../tests/wasm/callback-group-recovery/record.sh) reject hidden record types at dynamic casts.

The [Wasm reader](../../std/wasm.dx) retains the declared pair type when it removes a block label from a multi-result expression.
Destructuring can then recover the result slots even when every arm returns, throws or traps.
The [execution tests](../../tests/wasm-sections.mjs) compare both arms of a conditional, a tail call and a null-reference trap.

[Function reference tests and casts](../../.claude/skills/dx/references/types/casts.md) accept `funcref` and `non-null-funcref` targets without requiring a signature.
The [Wasm reader](../../std/wasm.dx) preserves nullability when recovering these instructions.
[Recovery tests](../../tests/wasm/callback-entry-recovery/cast.wast) check that a cast evaluates its operand once and traps on null before the next host call.

[Function cast branches](../../.claude/skills/dx/references/wasm-reader.md) can consume a typed callback or a null-only reference when the instruction declares an erased source.
The reader preserves the declared type and the remaining nullability on a failed cast.
The [callback checks](../../tests/wasm/callback-entry-recovery/branch.wast) exercise a literal function and a host call through both branch instructions.

The [callback field tests](../../tests/wasm/callback-field-recovery/run.sh) exercise standalone open and derived functions stored in records and arrays.
Recovery preserves the declared type across construction, nullable reads and updates by an independent client.
Immutable fields can narrow to a child callback in a derived layout while mutable fields remain invariant.
Callbacks in the same recursive group as their record retain separate rules.

Callback globals retain their declared function type when the initializer is a child.
The reader emits explicit widening for initializers and assignments and keeps reads of open and derived globals at their declared type.
The [callback global tests](../../tests/wasm/callback-subtype-recovery/global.sh) link original and rebuilt modules, update a shared mutable cell and reject narrowing on initialization, read or write.

The reader preserves named callback subtypes in parameters and results, including nested callbacks and multiple results.
The [boundary tests](../../tests/wasm/callback-subtype-recovery/run.sh) link a separate provider and client before and after two recovery passes.
Equivalent derived types share a declaration only when their parent chains agree.
An import cannot hide a nominal record in an ancestor by widening its parameter in a child signature.

Named function types support `:wasm/parent Base` and `:wasm/open :wasm/parent Base`.
The checker resolves ancestors in their declaring namespaces and checks parameter contravariance and result covariance across the native slot lists.
Use `(as Base child)` to widen a typed reference explicitly.
The emitter orders parents before children and rejects the reverse order in explicit recursion groups.
The [independent Wasm client](../../tests/wasm/cli-indirect-recovery/parent.wast) imports a child as its parent and exercises direct and indirect calls.

Named function types accept a trailing `:wasm/open` on both public and private declarations.
Functions annotated with `:wasm/type` and their typed references retain the non-final root.
The [linking test](../../tests/wasm/cli-indirect-recovery/open.wast) calls both through an independent Wasm client and rejects a final function with the same signature in the open import.

Known function references and typed nulls can call a parent signature through declared subtypes with wider reference parameters and narrower reference results.
Recovery checks each edge for parameter and result compatibility, equal arity and a non-final parent.
Every argument must fit the parent’s parameter before it widens for the child.
The callback tests check argument evaluation order and side effects before a typed null traps.
Ordinary calls keep the parent’s static result types.
A tail call checks the parent’s results against the caller before forwarding the child’s results in one step.

The reader preserves standalone open and derived function declarations for local callbacks.
The [callback tests](../../tests/wasm/callback-subtype-recovery/local.sh) cover nullable locals, explicit widening at assignment and ordinary and tail calls through a parent.
The reader checks the declared edges and charges ancestor signatures against the callback expansion limits.
Whole-module recovery retains unreferenced open functions while selected recovery only names reachable declarations.
The [CLI tests](../../tests/wasm/cli-callback-recovery/reexports.sh) link a re-exported open import to its original provider.

For a dynamic `nullfuncref` operand of `call_ref` or `return_call_ref`, recovery widens the reference to the nullable callback type before requiring a non-null callee.
The [null reference fixture](../../tests/wasm/cli-null-recovery/function.wast) checks that the argument has run once when the call traps on null.

Recovery checks a single `return_call_ref` result with the same assignment rules as a direct tail call.
A known null still needs a compatible result even though invoking it traps.
Widening a concrete record or array to its abstract heap uses static type ascription so the call stays in tail position.
The `callback-recovery` checks compare the rebuilt instructions, returned values and null traps with the original modules.

## Imported and exported signatures

Typed locals, block results, typed selections and direct function calls preserve continuation identity.
Wasm imports and exports can exchange nullable and non-null continuations through functions and globals.
The reader resolves concrete record and array types inside continuation globals and tables against the module’s declarations.
Selecting a global retains the types used by its signature and any earlier globals used by its initializer.

## Expansion limits and nested references

[Nested callback recovery](../../.claude/skills/dx/references/wasm-reader/callbacks.md) follows up to 16 function signatures along a chain of typed callbacks and continuations.
Each nested reference must point to an earlier type.
The reader allows 4,096 expanded callback nodes and slots per enclosing signature, counting each use of a shared type.
The reader reports `CallbackDepthLimit` or `CallbackSizeLimit` for an oversized exported signature and the recovery command prints the corresponding limit.
Handwritten dX types are independent of these recovery limits.
The [execution tests](../../tests/wasm/callback-entry-recovery/nested.sh) check function identity, null traps and nested type mismatches.
The [limit tests](../../tests/wasm/callback-limit-recovery/run.sh) check both recovery limits.

## Records and arrays in signatures

The reader resolves [concrete callback arguments and results](../../tests/gc-recovery.mjs) against the same declarations as direct function arguments.
A supported record or final root array in an earlier recursion group keeps its nullability and canonical layout through nested callbacks, ordinary calls and tail calls.
The reader follows the same dependencies through callback fields and elements of mutable arrays.
Named aggregate declarations separate inline signature expansions and preserve their individual limits.
Records nested inside an imported callback signature still require package identity.

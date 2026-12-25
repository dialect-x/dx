# Recovering a function

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Run `./dx recover FILE EXPORT` to write standalone dX source for one export to stdout.
In a dX program, call `(wasm/declaration bytes name)` on the same bytes.
`UnknownExport` carries the missing label.
For a local function, the reader also recovers the definitions it calls.
The source uses eligible unqualified ASCII function debug names for definitions, direct calls, references, table elements and imported function bindings.
The lowest Wasm index keeps a duplicate name.
Missing, reserved or conflicting spellings fall back to `f` followed by the function index.
Parameters that would shadow a selected function name use their positional spelling.
External import and export labels keep their exact original text, including quotes and Unicode.
Compile each returned source as its own module.
A function re-export retains its original host module and field and uses the imported function index directly.
Imports can have zero, one or multiple results, including mixed scalar widths.
Signature recovery for a re-export is independent of the instruction support for calls inside a recovered body.

## Recovered names

Parameter names in recovered declarations come from local-name metadata, indexed once for the entry and its reachable helpers.
For example, a subtraction can recover as `(i32/- right left)` when the binary reads parameter 1 before parameter 0.
Recovery accepts unqualified identifiers, including Unicode names.
It uses `p` followed by the original index for missing names, later duplicates, spellings outside its identifier subset and names reserved for generated code.
A malformed local-name map restores positional names throughout the recovery.
Standalone `wasm/expression` uses positional parameters.

Local names share the parameter namespace.
The earliest eligible slot in Wasm index order keeps each name.
The first assignment can appear as a named immutable binding even inside a block.
Later writes preserve values already on the operand stack.
When a local needs mutable storage across control flow, the cell carries its name.
A default-initialized named i32, i64 or supported nullable GC local can appear in the outer binding group.
The source compiler may inline unnamed values.

## Recovering several exports

Use `(wasm/all-declarations bytes)` to recover every local function and export.
The reader schedules definitions in function-index order and writes each body once, including unused helpers.
A local function can use a standalone function type with or without a parent, a member of a [group of function types](groups.md), a [recursive continuation’s callback](recursive-callbacks.md) or the function type of a [record with a recursive callback](recursive-callbacks.md#records-with-recursive-callbacks).
It can also share a group with [records and arrays](groups.md#functions-with-records-and-arrays).
An unsupported body fails the whole request.
Named export selections can omit an unrelated unsupported body.
Recovered definitions are private, and multi-value modules declare `(module/exports explicit)` so `std/pair` dependencies do not add host exports.
All supported imports retain their binary order, including unused functions, globals, tables, tags and memories.
The full reader also reconstructs unreferenced local globals, memories, tables and tags.
It preserves the IEEE bits of local f32 and f64 constants and all 16 bytes of a v128 constant.
A recovered vector initializer uses `(v128/literal [ ... ])` in Wasm lane order.
It emits integer cells in dependency order and preserves supported null, i31 and typed function reference initializers.
An unsupported private global fails filename-only recovery before the command writes source.
Each kind starts its local indices after its own imports.
Table initializers can refer to private functions.
A repeated host field triggers one lookup per import.
The host must supply each global with the required value type and mutability, each memory or table with compatible limits and each tag with its declared signature.
Active element segments can install functions into an unexported imported table, including when there are no exports.
Their order and bounds traps are observable during instantiation.
The returned text for an anonymous empty module is empty dX source.

Use `(wasm/declarations bytes (array/literal text/T "increment" "read"))` to recover named exports together.
Select functions, globals (numeric, vector or supported reference types), linear memories, reference tables and tags.
Each can be local or imported.
Tag aliases preserve exception identity and payload order.
The reader writes ordinary final signatures inline, including suspension tags with multiple reply values.
For an open, derived, self-recursive or grouped function it preserves the [named tag signature](../wasm-interop/exceptions.md#named-tag-signatures) with `:wasm/type`.
A local tag can use a stable signature even if another function in its group mentions a record without a package identity.
Importing or exporting the tag still requires stable signatures throughout the group.
Two functions with the same parameters and results occupy distinct positions within a group.
The [link tests](../../../../../tests/wasm/cli-callback-recovery/tags.sh) verify that selecting the wrong position still fails to link.
`TagSection` reports a malformed descriptor at a byte offset and `UnsupportedTag` identifies an unsupported tag index or type.
Any of these can be selected on its own.
An exported table retains its supported initializer, active elements and limits.
An indirect call observes a slot replacement made through any export of that table.
Names for one global share storage, including after a host write.
Memory exports preserve limits, sharing, address width and active data covered by the reader.
The returned source defines each reachable function and shared global once.
It emits export labels in request order.
Repeating a name emits one label, and two labels for the same function preserve its identity.
If the binary declares a start function, the recovered module calls it once during instantiation.
Local starts bring in their dependencies, and imported starts use the original host binding.
A startup trap prevents instantiation.
An invalid start index, signature or payload gives `StartSection` with the payload offset.
An empty selection gives `EmptySelection`.
An unknown label, out-of-range index, unsupported signature or malformed export kind fails the entire selection.

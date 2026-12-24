# Runtime storage and module dependencies

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The dX backend checks local globals of type `bool/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T` or `text/T` even when unused.
Initializers accept scalar constants, integer addition, subtraction and multiplication and reads of immutable globals.
A local definition must precede the read in its namespace.
A read through an import follows the dependency regardless of source position and cannot form a cycle.
Boolean literals use i32 zero and one.
An immutable global copy preserves the source bits during Wasm initialization.
Function reads normalize nonzero bits to one, including copies of host values and host writes to exported mutable cells.
Functions can use qualified names with `global/get` and can update mutable globals with `global/set`.
The writer emits only reachable globals and their dependencies.
Scalar globals and text literals share Wasm global indices while text data segments have their own numbering.
A text initializer can refer to a literal, an immutable import or an earlier immutable text global in its namespace.
A mutable text global starts with the same reference and retains its own writable cell.
Constant initializers can also supply typed function references, packed integers and null references.
Each imported global receives a slot before any local global, even when unused.
A constant expression can read an immutable imported cell regardless of declaration order or namespace.
Re-exporting an imported mutable global exposes the provider’s original cell.

The backend represents `text/T` as a non-null reference to a packed, mutable WasmGC array of 16-bit code units.
Text operations include length, indexing, [equality and slicing](../../compiler/text-op.dx).
[Equality](../../tests/text.test.dx) checks identity and length before comparing any code units.
It shares a loop with the [test runner’s prefix reader](tests.md) that stops at the first difference or the shorter length.
Slices validate the selected UTF-16 range.
The backend formats text, signed 32-bit and 64-bit integers, booleans and unit directly.
Other arguments to `text/format` call the receiver’s `text/Display` implementation.
It evaluates arguments in order, measures the output and fills one packed array from the end.
The emitter checks the sign bits of all partial lengths together before allocation, so a later wraparound cannot hide an overflow.
The reader’s `location` and `diagnostic` functions exercise this path with Unicode source positions.
Ordinary modules and commands share equal literals through one immutable global holding a non-null array allocated by `array.new_default`.
The module initializer fills each array with `array.init_data` from one shared passive segment of little-endian UTF-16 bytes.
It drops the segment once after the last copy and before calling the user start function.
The [text pool checker](../../verify/text-pool.md) verifies this sequence in emitted modules and checks the writer’s byte arithmetic.
A mutable global initialized from a literal holds its own reference to the shared array.

The test runner creates a fresh instance for each case.
After global initializers claim their literals, the emitter counts the remaining distinct values across the suite.
With at least 32 it packs those values into a separate passive data segment.
The first load of each value uses `array.new_data` and all later loads of the same value reuse the cached reference in that instance.
The [pipeline tests](../../compiler/pipeline.test.dx) check that a suite with only eligible literals loses its start function at the threshold while retaining one data segment.
The [text tests](../../tests/text.test.dx) check reference identity and mutation alongside active data and a dropped passive segment.
The writer omits unused helpers, literal storage and GC types.

Mutable WasmGC arrays support integer, boolean, unit, double and reference elements with either nullability.
[Reference array copies](../../tests/reference-arrays.test.dx) allow elements to widen as they move into the destination.
Both arrays retain their original element types.
Boolean and unit arrays have different group markers from integer arrays even though all three use 32-bit storage.
The backend handles literals, repetition, length, indexed reads and writes, fill and overlapping copy.
Command builds skip allocation for an immediate literal length or an in-bounds constant index.
The selected value remains on the operand stack while later initializers run, including mutations, traps and early exits.
Packed reads truncate to the slot width before signed or unsigned extension.
Dynamic and out-of-bounds indices retain the Wasm array access and its bounds check.
Large literals seed a fresh array with the first element and evaluate the remaining elements once in source order with bounded operand stack use.
The writer assigns heap type indices on demand.
Integer arrays alone require no packed text type.
`text/from-code-units` checks the selected integers and validates UTF-16 before returning text.
The comparison suite exercises this path through the reader’s own `delimiter` function.

Matches evaluate the subject once.
Arms run in order and support integer, boolean and text literals, inclusive integer ranges, alternatives, aliases, guards and wildcards.
Array patterns test exact lengths or prefixes before loading elements.
Alternative bindings follow the first matching choice, even when later choices bind the same names at different positions.
The comparison suite emits the private `separator` predicate directly from [the reader](../../std/reader.dx) and checks every UTF-16 code unit and signed boundary cases.
It also compares `reader/atom-end` and `text/line-end` on text passed from an independent WasmGC module, including long inputs, surrogate pairs and invalid starting offsets.

The [dependency report](../../compiler/dependency.dx) validates all starting namespaces and data paths before writing output.
It prints [JSON](data-imports.md) and [CSV](csv-imports.md) paths in quotes and keeps unquoted namespace names distinct.
It follows imports or reverse imports from all starts in one breadth-first traversal.
Direct reports list each immediate neighbor once in first-seen order.
The `--component` filter keeps nodes mutually reachable with at least one start in the selected report order.
It uses [`digraph/component-filter`](../../std/digraph.dx) to record selected components once for all starts.
The [graph tests](../../tests/digraph.test.dx) compare every start set across all 512 directed three-node graphs.
Run `tests/commands.sh dependency-graph` to [check traversal order, imported data and compiler diagnostics](../../tests/commands/dependency-graph.sh).
Run `./dx run --read-dir compiler compiler/dependency.dx --component signature` to inspect the signature checker’s import cycle.
For example, `./dx run --read-dir compiler compiler/dependency.dx --direct dependency` lists the tool’s own imports.
The graph uses source spellings and does not resolve external libraries.
See [directory and data queries](../../.claude/skills/dx/references/commands/search.md#directory-and-data-queries).

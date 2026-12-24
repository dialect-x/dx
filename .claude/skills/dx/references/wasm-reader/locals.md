# Returns, globals and local variables

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Use `wasm/defined-globals` to inspect each local global’s type, mutability and initializer in declaration order.
Count global imports separately when mapping a global index to a local definition.
Each initializer contains the instruction sequence through its final `End`.
A `RefFunc` operand identifies the function stored at initialization.
The [callback checks](../../../../../verify/function-identity.dx) compare that index with a factory result and table entries before calling the functions.

A reachable `return` takes the top i32 value after evaluating earlier stack operands.
Reconstruction emits `(return value)` and omits later instructions from the dX source.
The reader still decodes the entire body through its final `end`.
A reachable `unreachable` evaluates pending operands in order and then emits `(trap)`.
A `nop` emits no expression.
A Wasm `drop` reconstructs using `do`.
When an earlier value survives the drop, a local binding saves it before the discarded computation runs.

Standalone declaration recovery also accepts nullable and non-null typed callback parameters in any position.
Use the [callback signature rules](callbacks.md) for parameter and result types.
A recovered import or private helper retains those parameter types through ordinary and tail calls.
Parameter reassignment uses the declared type and preserves earlier reads.

Expression and declaration recovery accept no results, one scalar numeric result, or two independently typed scalar numeric results.
Declaration recovery also accepts a typed callback result and preserves its nullability.
A direct call evaluates the producing function once.
The caller can invoke the returned callback, pass it onward, or return it to the host.
A tail call may widen a non-null result to nullable.

For multiple results, declaration recovery imports `std/pair`, constructs right-nested pairs in Wasm result order and uses `export/values` to expose the native results.
Expression-only recovery emits `pair/make` and expects the caller to import `std/pair`.
Fallthrough requires exactly the declared stack shape.
An explicit return or branch to the function label takes the top declared results.
A procedure requires an empty stack at fallthrough.
An explicit return evaluates and discards its pending operands.
Procedure declarations use unit and `export/values` to preserve the Wasm signature.

Function bodies recover `global.get` and `global.set` for f32 and f64 cells.
Reads capture the value at the instruction, including across a host call that updates the same import.
A store takes the cell’s exact float type and requires a mutable declaration.
A float initializer may read an earlier immutable float of the same width.
Declaration recovery retains each intermediate global.
Expression-only recovery follows an immutable chain to its original literal bits or reports the originating import index.
A mutable local or an imported cell needs declaration recovery.

For an immutable local i64 global initialized by `i64.const`, both reader entry points can emit the literal directly.
Declaration recovery also emits imported i64 globals with their original names and mutability and local mutable globals with their literal initializers.
A read before a write retains its earlier value.
Stores require an i64 operand and a mutable destination.
An i64 initializer may also read an earlier immutable i64 global.
Initializers accept nested i64 addition, subtraction and multiplication.
Literal operands fold with 64-bit wraparound.
Import-dependent arithmetic is emitted in operand order.
Chains rooted in a literal fold to that value.
For chains rooted in a host import, declaration recovery emits the import and expression-only recovery reports its index.

Non-null callback, continuation and supported GC locals require a successful `local.set` or `local.tee` before `local.get`.
Parameters enter initialized.
A write counts in the current control frame and its descendants.
It cannot justify a read in a sibling arm or after the frame ends, even for a constant condition.
A premature read produces `UninitializedLocal` with the original index.
Keep this check separate from runtime storage.
A nullable cell can hold a value across branches without establishing that a write occurred.

Local indices start after the parameters.
A read before the first write reconstructs as `0` for an i32 local or `(i64/literal "0")` for an i64 local.
A nullable eq, i31, struct, array, erased callback, typed callback or continuation local starts at null on every invocation.
A first null assignment at function scope can initialize a fresh cell after the reader checks that the source heap type fits the declared local.
Writes to parameters and resets inside loops or branches remain explicit.
A read of a reference preserves object identity across later assignments and branches.
Both `local.set` and `local.tee` update the local, and `local.tee` also leaves the value on the stack.
In bodies with writes, computed values use sequential `let/*` bindings.
An earlier stack operand keeps the value it had before reassignment, and a computation can still trap when its stored result goes unused.

Top-level writes alone need no mutable cell.
A single nested assignment also stays immutable when every read follows it within its scope.
That scope includes the rest of its block, loop, protected body, legacy handler or conditional arm and any nested bodies there.
On loop reentry the assignment executes again before any such read.
For a local assigned inside control flow, a second write, an earlier read or a read outside the assignment’s scope requires a per-invocation cell.
This check includes parameters and decoded instructions in unreachable code.
An initial i32, i64 or v128 literal assigned at function scope can seed a fresh cell directly.
A parameter, a cell already in use or a write nested inside control flow keeps its separate assignment.
Non-null locals still require initialization on every path to a read.
The reader handles local declarations as counted groups.
Accessing a local with an unsupported type reports `UnsupportedLocalType`, and an out-of-range index reports `UnknownLocal`.
Both errors carry the original unsigned index in an i32.
Missing operands and a final stack with the wrong result count are also rejected.

# Blocks, loops and conditionals

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

The instruction cases `(BrOnCast offset depth source target)` and `(BrOnCastFail offset depth source target)` report the absolute offset of the GC opcode prefix and the unsigned label depth.
The descriptor variants `BrOnCastDescEq` and `BrOnCastDescEqFail` carry the same fields.
Both type fields are `wasm/RefType`.
The flags byte sets source nullability in bit 0 and target nullability in bit 1.
A reserved bit produces `InvalidCastFlags` at that byte.
The reader decodes the immediates independently of label arity.
For ordinary casts of a known null, source recovery takes the success path exactly when the destination is nullable.
It checks the encoded types and the label arguments before folding the branch.
The failure path carries the source heap type.
A block returning two nullable equality references recovers as a `(pair/T (Nullable eq/T) (Nullable eq/T))` and preserves the earlier operand.
For a runtime equality reference with an abstract eq, i31, struct or array target, recovery emits a conditional branch using `ref/test`.
The matching path yields the checked reference.
When a nullable target matches all nulls, the other path carries a non-null equality reference.
Both paths reuse the evaluated operand.

`RefI31`, `I31GetS` and `I31GetU` recover as `i31/from-i32`, `i32/from-i31` and `i32/from-i31-unsigned`.
Extraction from a nullable i31 emits a non-null check.
The check still runs when the result is discarded.

The decoded cases `(BrOnNull opcode-offset depth)` and `(BrOnNonNull opcode-offset depth)` carry the absolute opcode offset and unsigned label depth.
For `br_on_null`, null consumes the reference and branches with the label arguments beneath it.
Fallthrough retains the non-null reference and those arguments.
Recovery resolves a known null or known function directly.
A nullable callback global produces a run-time null test with any original branch hint.
A mutable global read uses its value at the original instruction.

For `br_on_non_null`, the taken edge supplies a non-null reference after any other label arguments.
The target can accept a function, external, GC, exception or continuation reference.
A null falls through with the reference removed and the earlier arguments still on the stack.
Even a literal null must match the target heap and all preceding arguments must have the expected types.

Declaration recovery accepts a single callback result on a block, including an indexed block signature.
Use the [callback signature rules](callbacks.md) for parameter and result types.
The recovered block has result type `(FnRef ...)` or `(Nullable (FnRef ...))` according to the Wasm declaration.
Its result can feed a subsequent `call_ref`.

The reader exposes `(Block block-type body)` and `(Loop opcode-offset block-type body)`.
The loop offset is the absolute byte position of the opcode.
Declaration recovery uses it to restore [loop frequencies](../wasm-interop/hints.md#loop-frequency) on surviving loops.
A loop simplified to a straight-line expression loses its hint.
An `end` closes the innermost construct.
An `else` must belong to the immediately enclosing `if`.
Blocks and loops accept mixed numeric, vector and supported reference parameters.
Loop backedges check the type of each input slot independently of the loop result.
Each construct can return multiple supported numeric or reference values.
The reader checks each result position separately.
Three or more results use right-nested pairs in declaration order.
Function signatures use the same ordering.

A labeled block carries its declared result type.
When the reader removes the label of a multi-result expression, it keeps the type with an explicit `as` around the whole expression.
For example, `(as (pair/T i32/T i64/T) (return 42))` supplies both types to the surrounding destructuring even though the return leaves the function before it can produce a pair.
The same rule covers a conditional with an early exit in each arm.

A branch carrying an i64 to the block or function label checks its width, as does normal fallthrough.
When compiling an expression recovered from a multi-result scope, import `std/pair` even if the enclosing function returns a scalar.
Standalone declaration recovery adds this import automatically.
An indexed loop takes its initial values from the enclosing stack and its next iteration’s values from the taken backedge.
All backedge arguments refer to the current iteration, so two slots can exchange values.
An untaken backedge leaves those arguments on the stack.
The reader exposes `(Br depth)` and `(BrIf opcode-offset depth)` with the unsigned Wasm label depth.
Recovery reads the likelihood at the original opcode offset and uses it on the dX conditional guarding the transfer.
A likely taken branch becomes `if/likely` for both a loop backedge and a block exit.
Depth zero targets the innermost construct.
A block or conditional exit carries its declared results in order.
A loop branch restarts its body.
A branch to the function label returns.
An untaken `br_if` consumes only its condition and leaves its branch arguments on the stack.
`(BrTable depths fallback)` preserves the ordered case depths and the default depth.
Recovery emits an i32 match on the selector.
An out-of-range unsigned selector takes the default, including when there are no cases.
All destinations must take the same number of operands.
Each destination checks the original operands independently and widens references to its own declared types.
For example, the following module sends a non-null i31 value to either an inner `eqref` block or an outer `anyref` block.
Changing the inner result to `externref` or removing that result makes the branch invalid.

```dx
(import std/wasm)

(test "branch table destinations accept different supertypes of an i31"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 6 1 96 1 127 1 110
    3 2 1 0
    7 8 1 4 112 105 99 107 0 0
    10 23 1 21 0 2 110 2 109 65 12 251 28 32 0 14 1 0 1 11 26 208 110 11 11)
    (and
      (match (wasm/declaration data "pick") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 38 111)
        (match (wasm/declaration data "pick")
          ((Err (Expression (BranchTypeMismatch 0))) true)
          (_ false)))
      (do
        (byte-array/set data 38 64)
        (match (wasm/declaration data "pick")
          ((Err (Expression (BranchTypeMismatch 0))) true)
          (_ false))))))
```

A reachable depth outside the enclosing labels reports `UnknownLabel`.
A block body starts with its declared operands in their original order.
Values below those operands remain on the enclosing stack.
A loop that reaches its end falls through after one pass.

Declaration recovery restores [function priorities](../wasm-interop/hints.md#function-priorities) from `metadata.code.compilation_priority` before the code section.
The section uses absolute function indices and offset zero.
Only function imports contribute to the index base.
Recovery reads at most two unsigned words inside each length-delimited payload and skips future fields.
It ignores nonzero offsets and discards the priority map on malformed lengths, duplicate function priorities or invalid indices.
Selecting a subset of exports can change the indices, so recompile the declarations to generate fresh metadata.

The reader records direct calls as `(Call opcode-offset index)` or `(ReturnCall opcode-offset index)`.
Both carry the absolute byte offset of the opcode and the target function index.
Declaration recovery restores [call frequencies](../wasm-interop/hints.md#call-frequency) from `metadata.code.instr_freq` at matching offsets.
The offset in the section starts at the function’s local declaration vector.
Recompute it after emitting locals, spills and expanded function indices.
A hint on the immediate following an opcode must never attach to that call.

Declaration recovery reads [predicted call targets](../wasm-interop/hints.md#predicted-call-targets) from `metadata.code.call_targets`.
Each payload contains pairs of unsigned LEB128 function indices and percentages.
The reader checks the payload boundary, distinct indices and the total percentage.
It uses declarations retained by executable dependencies and compares their signatures with the invocation.
A later definition can supply a prediction without changing which functions are selected.
When a known reference becomes a direct call, only the frequency remains applicable.

The body reader represents a nested conditional as `(If opcode-offset block-type then-arm else-arm)`.
The opcode offset is absolute within the original module.
Expression and declaration recovery use this position to restore `if/likely` and `if/unlikely` from body-relative branch hints.
Both paths also restore `:frequency` at the same opcode from `metadata.code.instr_freq`.
The decoder reads the sections independently so a truncated section leaves the other hint intact.
Each payload must be a single byte and a direction must be zero or one.
Its block type can be empty, a single value type, or a type index.
The optional else arm distinguishes an absent else from an explicitly empty arm.
Only the outer function terminator appears as `End`.
An `if` with numeric, vector or supported reference parameters reconstructs as a dX `if`.
Its block signature may name a module type index.
A zero-result arm must fall through with an empty stack or exit early.
Both arms start with the same input values, evaluated before the condition.
An omitted else passes its inputs through and requires each declared input type to fit the corresponding result.
A narrow operand passed to a wider input slot cannot justify a narrower result.
The condition runs once.
Only the selected arm executes its calls, writes, returns or traps.
Each conditional arm has its own scope, so a local assigned in one arm and read in the other needs a cell.
Unsupported block signatures report `UnsupportedControl`.

This module takes an `externref` and an i32 condition.
Its second signature describes the input and result of the `if`.
The true arm drops the reference and produces null.
The implicit false arm returns the same reference.
Changing byte 19 from `externref` to `funcref` makes the input incompatible at the third instruction.

```dx
(import std/wasm)

(test "a conditional checks its reference input before either arm"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 12 2 96 2 111 127 1 111 96 1 111 1 111
    3 2 1 0
    7 7 1 3 114 117 110 0 0
    10 14 1 12 0 32 0 32 1 4 1 26 208 111 11 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 19 112)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedOperandType 2))) true)
          (_ false))))))
```
